/** The width of a member on the big screen at full size (see `ScreenMember`), in rem. */
export const memberWidth = 6.5;

/** The zooms the members of large teams get, largest first: below half size names are no longer readable. */
export const memberZooms: readonly number[] = [1, 0.8, 0.65, 0.5];

/** How members are laid out: rows of `memberWidth` wide members, `gap` rem apart (both at full size). */
export interface MemberRows {
  /** The height of a member at full size, in rem. */
  readonly height: number;
  /** The gap between members and between rows at full size, in rem. */
  readonly gap: number;
}

/** Members with their names only, 1.25rem apart (the event start, the rosters of the results). */
export const namedMembers: MemberRows = { height: 7.35, gap: 1.25 };

/** How many members fit a row `width` rem wide at `zoom` (at least one). */
export function perRow(layout: MemberRows, width: number, zoom: number): number {
  return Math.max(1, Math.floor((width / zoom + layout.gap) / (memberWidth + layout.gap)));
}

/** The height of `count` members in rows `width` rem wide at `zoom`, in rem. */
export function membersHeight(
  layout: MemberRows,
  count: number,
  width: number,
  zoom: number,
): number {
  const rows = Math.ceil(count / perRow(layout, width, zoom));
  return (rows * layout.height + (rows - 1) * layout.gap) * zoom;
}

/**
 * The largest zoom at which `count` members fit a box `width` × `height` rem; the smallest zoom when none does
 * (the last rows are then cut off).
 */
export function fitZoom(layout: MemberRows, count: number, width: number, height: number): number {
  return (
    memberZooms.find((zoom) => membersHeight(layout, count, width, zoom) <= height) ??
    memberZooms.at(-1)!
  );
}
