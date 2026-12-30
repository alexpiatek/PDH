"""Run privately as root with the admin's Nakama UUID before enabling BONDI_MFA."""
import base64
import getpass
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sys
import time
import uuid


def code(key, step):
    digest = hmac.new(key, step.to_bytes(8, "big"), hashlib.sha1).digest()
    start = digest[-1] & 15
    number = int.from_bytes(digest[start:start + 4], "big") & 0x7fffffff
    return f"{number % 1000000:06d}"


def enroll():
    if not (sys.stdin.isatty() and sys.stdout.isatty() and os.geteuid() == 0):
        sys.exit("Run in a private root terminal.")
    uid = str(uuid.UUID(sys.argv[1]))
    path = Path("/etc/bondi/admin-mfa.env")
    key = secrets.token_bytes(20)
    secret = base64.b32encode(key).decode()
    print("Google Authenticator > Enter a setup key > Bondi Poker > Time based")
    print(secret)
    token = getpass.getpass("Enter the six-digit code to verify setup: ")
    if not hmac.compare_digest(token, code(key, int(time.time()) // 30)):
        sys.exit("Verification failed. Discard that entry and start again.")
    with path.open("x", opener=lambda p, f: os.open(p, f, 0o600)) as out:
        out.write("BONDI_MFA_KEYS='" + json.dumps({uid: secret}) + "'\n")
    print("Verified and saved. Load admin-mfa.env in pdh-web before enabling MFA.")


if __name__ == "__main__":
    enroll()
