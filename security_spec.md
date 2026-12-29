# Cloud Database Security Specification

## 1. Data Invariants
1. Every school metadata doc, backup snapshot, and table chunk belongs strictly to a single verified Firebase Auth `uid` (`ownerUid == request.auth.uid`) under `/users/{userId}/schools/{schoolId}/...`.
2. Unverified users (`email_verified != true`) and unauthenticated callers have zero read or write access.
3. No base64 images or unbounded arrays may be stored in Firestore; chunk `rows` lists are bounded to `<= 200` items per chunk document.
4. All IDs (`userId`, `schoolId`, `backupId`, `chunkId`) must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
5. `createdAt` / `updatedAt` timestamps must strictly equal `request.time` (server timestamps).
6. Snapshot headers and table chunks must be created atomically with their parent document present (`existsAfter(...)`).
7. Once a backup snapshot reaches terminal status `completed` or `archived`, non-admin updates cannot alter its counts, `ownerUid`, `schoolId`, `backupId`, or `createdAt` (only archiving `label`/`status` is permitted for owners).
8. `allow list` queries strictly evaluate `resource.data.ownerUid == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-user read/write**: User B reads `/users/userA/schools/SCH-001/backups/b1` -> `PERMISSION_DENIED`.
2. **Unverified admin email spoof**: Token with `email: "tariquli452@gmail.com"` and `email_verified: false` -> `PERMISSION_DENIED`.
3. **Owner UID spoofing**: Create snapshot under `/users/userA/...` with `ownerUid: "userB"` -> `PERMISSION_DENIED`.
4. **Shadow field injection**: Add `"isAdmin": true` or `"ghost": 1` to backup header -> `PERMISSION_DENIED`.
5. **Client timestamp forgery**: Set `createdAt` to client `new Date()` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
6. **ID poisoning**: Pass a 200-char or `../` containing `backupId` -> `PERMISSION_DENIED`.
7. **Orphaned chunk write**: Create a chunk whose parent backup doc does not exist -> `PERMISSION_DENIED`.
8. **Unbounded array bomb**: Chunk with `rows.size() == 250` -> `PERMISSION_DENIED`.
9. **Wrong row element type**: Chunk with `rows: ["not-a-map"]` -> `PERMISSION_DENIED`.
10. **Invalid table name**: Chunk with `tableName: "admin_credentials"` -> `PERMISSION_DENIED`.
11. **Terminal state tampering**: Mutate `totalRecords` or `schoolId` on an existing `completed` snapshot -> `PERMISSION_DENIED`.
12. **Blanket list query**: Query collection without `where('ownerUid', '==', uid)` -> `PERMISSION_DENIED`.
