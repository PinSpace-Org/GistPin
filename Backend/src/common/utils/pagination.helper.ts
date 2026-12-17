export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    count: number;
    cursor: string | null;
    hasMore: boolean;
  };
}

export class PaginationHelper {
  /**
   * Encode a Date into a base64 cursor string.
   */
  static encodeCursor(date: Date): string {
    return Buffer.from(date.toISOString()).toString('base64');
  }

  /**
   * Decode a base64 cursor string back to an ISO date string.
   * Returns null if the cursor is invalid.
   */
  static decodeCursor(cursor: string): string | null {
    try {
      const decoded = Buffer.from(cursor, 'base64').toString('utf8');
      // Supports legacy ISO cursor and composite "iso|id" cursor.
      const [datePart] = decoded.split('|');
      const date = new Date(datePart);
      if (isNaN(date.getTime())) return null;
      return decoded;
    } catch {
      return null;
    }
  }

  /**
   * Build a paginated response from a list of items.
   * Pass limit+1 rows to detect hasMore without an off-by-one on exact pages.
   * The last returned item's created_at is used as the next cursor.
   */
  static buildResponse<T extends { created_at: Date }>(
    items: T[],
    limit: number,
  ): PaginatedResponse<T> {
    const hasMore = items.length > limit;
    const data = hasMore ? items.slice(0, limit) : items;
    const lastItem = data[data.length - 1];
    const cursor = hasMore && lastItem ? PaginationHelper.encodeCursor(lastItem.created_at) : null;

    return {
      data,
      pagination: {
        count: data.length,
        cursor,
        hasMore,
      },
    };
  }
}
