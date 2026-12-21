import { z } from "zod";

export const markNotificationsReadSchema = z.union([
  z.object({
    markAll: z.literal(true),
  }),
  z.object({
    notificationId: z.string().uuid("Invalid notification ID"),
  }),
]);

export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;
