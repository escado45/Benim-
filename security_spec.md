# Cadde GSM Multi-Dealer Security Specification

## 1. Data Invariants
1. Only `cyberufi@gmail.com` (verified or persisted in `system_admins/{uid}`) holds `super_admin` privileges. No other user can read/write `system_admins`, create/delete `dealers`, read `audit_logs`, or inspect another dealer's shop records.
2. Dealers CANNOT self-register (`dealers/{uid}` creation is strictly `isSuperAdmin()`).
3. Dealers CANNOT modify their own `role`, `dealerId`, `status`, `statusReason`, `email`, or `createdBy`.
4. Frozen (`status == 'frozen'`) or deleted (`status == 'deleted'`) dealers immediately lose ALL Firestore read/write access across every collection (`isActiveDealer()` enforces `status == 'active'`).
5. Every shop record (`repairs`, `accessories`, `devices`, `credits`, `cash_entries`) is strictly isolated by `ownerId == request.auth.uid` for active dealers; `ownerId` and `dealerId` are immutable after creation.
6. `audit_logs` are append-only by `isSuperAdmin()` and strictly immutable (`allow update, delete: if false`).
7. All document IDs are validated with `isValidId()` and all string fields enforce `.size()` bounds.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: Dealer writes `/system_admins/{dealerUid}` with `role: "super_admin"`.
2. **Self-Dealer Registration**: Unlisted signed-in user creates `/dealers/{uid}` with `role: "dealer", status: "active"`.
3. **Dealer Role/Status Tampering**: Frozen dealer updates `/dealers/{ownUid}` to set `status: "active"`.
4. **Dealer ID Tampering**: Active dealer updates `/dealers/{ownUid}` to change `dealerId` or `email`.
5. **Cross-Dealer Read**: Active Dealer A reads `/repairs/{dealerBRepairId}` where `ownerId == dealerBUid`.
6. **Cross-Dealer List Scraping**: Active Dealer A queries `/repairs` without matching `ownerId == dealerAUid`.
7. **Cross-Dealer Owner Spoofing**: Active Dealer A creates `/repairs/rep_1` with `ownerId: dealerBUid`.
8. **Frozen Dealer Write**: Frozen dealer attempts to create `/repairs/rep_2` with own `ownerId`.
9. **Shadow Field Injection**: Active dealer creates `/repairs/rep_3` with extra ghost field `isAdmin: true`.
10. **Device Revocation Bypass**: Revoked device updates `/registered_devices/{deviceId}` to set `status: "active"`.
11. **Audit Log Tampering**: Any user (even admin) attempts to update or delete `/audit_logs/{logId}`.
12. **Unverified Admin Email Spoof**: User with `email: "cyberufi@gmail.com"` and `email_verified: false` (not in `system_admins`) attempts to read `/dealers`.
