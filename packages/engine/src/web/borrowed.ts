/** Marks audio that is only listened to and belongs to no project. */
const PREFIX = "borrowed-";

export function newBorrowedId(): string {
  return PREFIX + crypto.randomUUID();
}

export function isBorrowed(id: string): boolean {
  return id.startsWith(PREFIX);
}
