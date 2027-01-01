import { z } from 'zod';
import { MAX_DRAW_RANGE_SPAN } from './rng.ts';

export const actorNameSchema = z
  .string()
  .trim()
  .min(2, 'El nombre debe tener al menos 2 caracteres.')
  .max(60, 'El nombre no puede superar 60 caracteres.');

export const drawParamsSchema = z
  .object({
    title: z.string().trim().max(120).optional().nullable(),
    minNum: z.number().int().min(0).max(9999).default(1),
    maxNum: z.number().int().min(1).max(9999).default(40),
    noRepeatEnabled: z.boolean().default(false),
    noRepeatWindow: z.number().int().min(1).max(50).default(3),
    spinMode: z.enum(['manual', 'auto']).default('manual'),
    bafflesEnabled: z.boolean().default(true),
    clientTimezone: z.string().trim().max(64).optional().nullable(),
  })
  .refine((val) => val.maxNum > val.minNum, {
    message: 'El número «Hasta» debe ser mayor que «Desde».',
    path: ['maxNum'],
  })
  .refine((val) => val.maxNum - val.minNum + 1 <= MAX_DRAW_RANGE_SPAN, {
    message: `El rango máximo permitido es de ${MAX_DRAW_RANGE_SPAN} números.`,
    path: ['maxNum'],
  });

export const loginSchema = z.object({
  password: z.string().min(1, 'Introduce la clave de acceso.'),
  actorName: actorNameSchema,
});

export const startDrawSchema = z.union([
  z.object({
    drawId: z.string().uuid(),
    actorName: actorNameSchema,
    clientTimezone: z.string().trim().max(64).optional().nullable(),
  }),
  drawParamsSchema.and(
    z.object({
      actorName: actorNameSchema,
    })
  ),
]);

export const drawIdSchema = z.object({
  drawId: z.string().uuid(),
});

export const stopDrawSchema = z.object({
  drawId: z.string().uuid(),
  actorName: actorNameSchema,
  reason: z.string().trim().max(240).optional().nullable(),
});

export const closeDrawSchema = z.object({
  drawId: z.string().uuid(),
  actorName: actorNameSchema,
});

export const deleteDrawSchema = z.object({
  actorName: actorNameSchema,
  reason: z.string().trim().max(240).optional().nullable(),
});
