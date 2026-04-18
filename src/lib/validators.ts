import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12, "Passwort muss mindestens 12 Zeichen haben"),
});

export const registerSchema = loginSchema.extend({
  name: z.string().min(1).max(100),
  familyName: z.string().min(1).max(100),
});
