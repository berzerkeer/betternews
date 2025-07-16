import { adapter } from "~/adapter.ts";
import { Lucia } from "lucia";

export const lucia = new Lucia(adapter, {
  sessionCookie: {
    attributes: {
      secure: true,
      httpOnly: true,
      sameSite: "strict",
    },
  },
  getUserAttributes: (att) => {
    return { username: att.username };
  },
});

// IMPORTANT!
declare module "lucia" {
  interface Register {
    Lucia: typeof lucia;
    DatabaseUserAttributes: { username: string }; // return username aswell with user attributes to use it in user pages without needing to query db for username again
  }
}
