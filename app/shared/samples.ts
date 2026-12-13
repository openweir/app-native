import { host } from "nsh";

/** The development sample data (a provider account, subscriptions, connections, backups) shows only
 * when the embedding app asks for it with the launch parameter `samples` — tests and design review.
 * The app itself starts with the user's own data: nothing until they sign in or import. */
export const samples = host.params.samples === true;
