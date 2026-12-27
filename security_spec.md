# Cadde GSM Security Specification (Phase 0)

## Data Invariants
1. **Strict Ownership**: Every document in `repairs`, `accessories`, `devices`, `shared_devices`, `credits`, and `cash_entries` MUST have an immutable `ownerId` matching `request.auth.uid` with a verified email (`request.auth.token.email_verified == true`).
2. **No Blanket Reads / PII Isolation**: Customer phone numbers and financial ledgers are strictly readable (`get` and `list`) only by the owning verified user (`resource.data.ownerId == request.auth.uid`).
3. **Strict Schema & Volumetric Bounds**: All strings enforce explicit `.size()` min/max bounds matching `firebase-blueprint.json`; all prices/amounts/stocks are non-negative numbers within sane upper limits; no unknown shadow keys are accepted (`hasOnly`).
4. **Temporal Integrity**: `createdAt` and `updatedAt` MUST equal `request.time` on creation; `createdAt` is immutable and `updatedAt` MUST equal `request.time` on update.
5. **Terminal State Locking**: Once a repair reaches `Teslim Edildi`, a device or shared device reaches `Satıldı`, or a credit record reaches `Kapandı`, no subsequent updates are allowed.
6. **Path ID Hardening**: All single-document operations (`get`, `create`, `update`, `delete`) validate document IDs against `^[a-zA-Z0-9_\-]+$` with length <= 128.

## The Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Create**: `repairs/r1` with `ownerId: "victim_uid"` sent by `attacker_uid` -> MUST be `PERMISSION_DENIED`.
2. **Unverified Email Write**: Valid repair payload sent when `email_verified: false` -> MUST be `PERMISSION_DENIED`.
3. **Shadow Field Injection (Create)**: `repairs/r2` containing an extra undeclared field `isAdmin: true` -> MUST be `PERMISSION_DENIED`.
4. **Shadow Field Injection (Update)**: Updating `repairs/r1` with `affectedKeys` including `isVerified: true` -> MUST be `PERMISSION_DENIED`.
5. **Owner Hijack on Update**: Updating `repairs/r1` to change `ownerId` to another UID -> MUST be `PERMISSION_DENIED`.
6. **Terminal State Mutation (Repair)**: Updating a repair whose existing `status == "Teslim Edildi"` -> MUST be `PERMISSION_DENIED`.
7. **Terminal State Mutation (Veresiye)**: Updating a credit record whose existing `status == "Kapandı"` -> MUST be `PERMISSION_DENIED`.
8. **Value Poisoning / Oversized String**: Sending `customerName` with 500 characters (> 100 max) -> MUST be `PERMISSION_DENIED`.
9. **Negative Financial Amount**: Creating a `cash_entries` document with `amount: -500` or `credits` with `paidAmount > totalAmount` -> MUST be `PERMISSION_DENIED`.
10. **Forged Client Timestamp**: Creating a document with a backdated `createdAt` instead of `request.time` -> MUST be `PERMISSION_DENIED`.
11. **Path ID Poisoning**: Creating a document with ID containing spaces/symbols or > 128 chars -> MUST be `PERMISSION_DENIED`.
12. **Cross-Tenant PII Read / Blanket List**: Authenticated user B attempting `get` or unscoped `list` on user A's `repairs` or `credits` -> MUST be `PERMISSION_DENIED`.
