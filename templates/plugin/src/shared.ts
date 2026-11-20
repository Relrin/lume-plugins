/** What the plugin's code and its views say to each other, written once for both. */

/** The calls a view makes of the plugin's code, by name. */
export const CALLS = { count: "count", add: "add" } as const;

/** The events the plugin's code sends its views. */
export const EVENTS = { count: "count" } as const;

/** The plugin's views, by the names the manifest gives them. */
export const VIEWS = ["side", "main"] as const;
