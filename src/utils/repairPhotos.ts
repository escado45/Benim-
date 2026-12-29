import type { RepairTicket } from '../types/shop';

export const MAX_REPAIR_PHOTOS = 4;
export const MAX_REPAIR_PHOTO_LENGTH = 220_000;

/**
 * Validates a single repair photo reference:
 * accepts either a Firebase Storage HTTPS URL or a compressed inline data:image/ URL
 * within Firestore rule bounds.
 */
export function isValidRepairPhotoEntry(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed.length < 11 || trimmed.length > MAX_REPAIR_PHOTO_LENGTH) return false;
  return trimmed.startsWith('https://') || trimmed.startsWith('data:image/');
}

export function isFirebaseStoragePhotoUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  return url.includes('firebasestorage') || url.startsWith('gs://');
}

export function isInlineDataImageUrl(url: string): boolean {
  return typeof url === 'string' && url.startsWith('data:image/');
}

/**
 * Sanitizes, deduplicates, and caps a repair photo list to MAX_REPAIR_PHOTOS (4).
 */
export function normalizeRepairPhotoList(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of photos) {
    if (!isValidRepairPhotoEntry(item)) continue;
    const trimmed = item.trim();
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
    if (clean.length >= MAX_REPAIR_PHOTOS) break;
  }
  return clean;
}

/**
 * Resolves the authoritative photo list for a repair ticket, preferring cloud-synced
 * `ticket.photos` when present and falling back to locally cached photos so legacy
 * records never lose photos before backfill completes.
 */
export function resolveRepairPhotosForTicket(
  ticket: Pick<RepairTicket, 'id' | 'photos'> | null | undefined,
  localPhotoMap: Record<string, string[]>
): string[] {
  if (!ticket) return [];
  if (Array.isArray(ticket.photos) && ticket.photos.length > 0) {
    return normalizeRepairPhotoList(ticket.photos);
  }
  const cached = localPhotoMap[ticket.id];
  if (Array.isArray(cached) && cached.length > 0) {
    return normalizeRepairPhotoList(cached);
  }
  return [];
}

/**
 * Merges cloud-synced repair photos into the local photo cache map without losing
 * legacy local-only photos, while pruning tickets that were explicitly deleted.
 */
export function mergeRepairPhotosIntoLocalMap(
  tickets: Array<Pick<RepairTicket, 'id' | 'photos'>>,
  existingLocalMap: Record<string, string[]>,
  deletedIds: Record<string, string> = {}
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  const ticketById = new Map<string, Pick<RepairTicket, 'id' | 'photos'>>();

  for (const t of tickets) {
    if (t && typeof t.id === 'string' && !(t.id in deletedIds)) {
      ticketById.set(t.id, t);
    }
  }

  // First carry over any existing local photos for non-deleted tickets
  for (const [id, photos] of Object.entries(existingLocalMap)) {
    if (id in deletedIds) continue;
    const ticket = ticketById.get(id);
    if (ticket && Array.isArray(ticket.photos)) {
      // Cloud explicitly owns the photos array (either updated list or explicitly emptied)
      const normalized = normalizeRepairPhotoList(ticket.photos);
      if (normalized.length > 0) {
        next[id] = normalized;
      }
      continue;
    }
    const normalizedLocal = normalizeRepairPhotoList(photos);
    if (normalizedLocal.length > 0) {
      next[id] = normalizedLocal;
    }
  }

  // Then apply all cloud-synced ticket photos (real-time additions/updates from any device)
  for (const [id, ticket] of ticketById.entries()) {
    if (Array.isArray(ticket.photos)) {
      const normalized = normalizeRepairPhotoList(ticket.photos);
      if (normalized.length > 0) {
        next[id] = normalized;
      } else {
        delete next[id];
      }
    }
  }

  return next;
}

/**
 * Finds cloud repair tickets that do not yet have cloud-backed photos (`photos === undefined`)
 * even though this device still has locally cached photos for them, so they can be
 * automatically uploaded and backed up to Firebase without user intervention.
 */
export function findLegacyTicketsNeedingPhotoBackfill(
  tickets: Array<Pick<RepairTicket, 'id' | 'photos'>>,
  localPhotoMap: Record<string, string[]>
): Array<{ ticketId: string; photos: string[] }> {
  const pending: Array<{ ticketId: string; photos: string[] }> = [];
  for (const ticket of tickets) {
    if (!ticket || typeof ticket.id !== 'string') continue;
    // Only backfill legacy tickets where cloud `photos` was never written (undefined)
    if (ticket.photos !== undefined) continue;
    const local = normalizeRepairPhotoList(localPhotoMap[ticket.id]);
    if (local.length > 0) {
      pending.push({ ticketId: ticket.id, photos: local });
    }
  }
  return pending;
}

/**
 * Returns Firebase Storage URLs that were present previously and are no longer
 * referenced in the next photo list (used ONLY when deleting a ticket or explicitly
 * removing a photo during ticket edit).
 */
export function getRemovedStoragePhotoUrls(
  previousPhotos: string[] | undefined,
  nextPhotos: string[] | undefined
): string[] {
  const prev = normalizeRepairPhotoList(previousPhotos);
  const nextSet = new Set(normalizeRepairPhotoList(nextPhotos));
  return prev.filter((url) => isFirebaseStoragePhotoUrl(url) && !nextSet.has(url));
}

/**
 * Preserves local photos onto a ticket snapshot when an incoming update lacks the `photos`
 * field (backward compatibility for legacy docs).
 */
export function attachMissingLocalPhotosToTickets(
  tickets: RepairTicket[],
  localPhotoMap: Record<string, string[]>
): RepairTicket[] {
  return tickets.map((ticket) => {
    if (Array.isArray(ticket.photos) && ticket.photos.length > 0) {
      return ticket;
    }
    const local = normalizeRepairPhotoList(localPhotoMap[ticket.id]);
    if (ticket.photos === undefined && local.length > 0) {
      return { ...ticket, photos: local };
    }
    return ticket;
  });
}
