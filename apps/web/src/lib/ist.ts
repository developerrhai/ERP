// Business dates follow India time, whatever the computer's clock zone or the UTC date says.
export const todayIst = (): string => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
