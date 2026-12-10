# RECO V2 Firestore Security Specification

## 1. Data Invariants
- `/users/{userId}` documents belong exclusively to the authenticated Firebase user whose `request.auth.uid == userId`.
- Subcollections `/users/{userId}/friends/{friendId}`, `/users/{userId}/chatMessages/{messageId}`, and `/users/{userId}/vault/{vaultId}` require an existing parent `/users/{userId}` document (Master Gate) and belong exclusively to `isVerifiedOwner(userId)`.
- Document IDs must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
- PII (`email`) and private social data (`friends`, `chatMessages`, `vault`) are strictly isolated: non-owners have zero read or write access.
- Every `allow list` rule explicitly enforces `resource.data.ownerUid == request.auth.uid`.
- All writes require a verified identity (`request.auth.token.email_verified == true`) and pass strict `isValid*` schema helpers.
- `uid`, `ownerUid`, `messageId`, and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` must equal `request.time`.
- All strings have explicit `.size()` bounds and all arrays have strict `.size()` caps and first-element type guards.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated `get` on `/users/uid123` or `/users/uid123/friends/f1`.
2. Authenticated non-owner `get` or `list` on `/users/otherUid/friends` or `/users/otherUid/chatMessages` (PII & chat isolation check).
3. Any `list` query on `/users` collection (collection scraping check).
4. Create with spoofed `uid` or `ownerUid` (`incoming().ownerUid != request.auth.uid`).
5. Create with unverified email (`email_verified == false`).
6. Shadow field injection (`isAdmin: true` or `role: "admin"` added to user, friend, chat, or vault doc).
7. Oversized string DoS (`displayName` > 60 chars, `text` > 1000 chars, or `avatarUrl` > 500 chars).
8. Oversized array DoS (`likedTracks` > 200 items, `playlists` > 30 items, or `preferredLanguages` > 16 items).
9. Orphaned subcollection write when parent `/users/{userId}` does not exist (Master Gate check).
10. Client-forged timestamp (`createdAt != request.time` or `updatedAt != request.time`).
11. Immutable field tampering on update (attempting to mutate `uid`, `ownerUid`, `createdAt`, or updating an immutable `chatMessages` doc).
12. Invalid vault ID write (creating `/users/{userId}/vault/arbitraryDoc` when only `vaultId == 'library'` is permitted).
