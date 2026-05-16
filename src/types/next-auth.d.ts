import "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      familyId: string;
      locale: string;
      role: string;
    };
  }
}
