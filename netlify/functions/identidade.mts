import type { UserSignupEvent } from "@netlify/functions";

// Quem marca "Sou mestre" no cadastro recebe o papel `mestre` quando a conta é criada.
export default {
  userSignup(event: UserSignupEvent) {
    if (event.user.userMetadata?.mestre !== true) return;
    const roles = (event.user.appMetadata?.roles as string[] | undefined) ?? [];
    if (roles.includes("mestre")) return;
    return {
      user: {
        ...event.user,
        appMetadata: { ...event.user.appMetadata, roles: [...roles, "mestre"] },
      },
    };
  },
};
