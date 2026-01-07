import { prisma } from "../db.js";
import { z } from "zod";
import { nowInVietnam } from "../utils/time.js";

const DataFilter = z.object({
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.enum(["id", "temperature", "humidity", "light", "dust", "co2", "createdAt"]).default("id"),
  order: z.enum(["asc", "desc"]).default("desc"),
  q: z.string().optional()
});

const normalizeWarning = (source, dust, co2) => {
  if (typeof source === "boolean") return source;
  if (typeof source === "number") return source !== 0;
  if (typeof source === "string") {
    const s = source.trim().toLowerCase();
    if (!s) return null;
    if (["1", "true", "on", "yes", "warn", "warning", "alert"].includes(s)) return true;
    if (["0", "false", "off", "no"].includes(s)) return false;
  }
  if (typeof dust === "number" && typeof co2 === "number") {
    return dust > 50 && co2 > 50;
  }
  return null;
};

export async function getTableData(req, res, next) {
  try {
    const { page, pageSize, sortBy, order, q } = DataFilter.parse(req.query);

    const where = (q !== undefined && q !== "")
      ? (() => {
          const n = Number(q);
          if (!Number.isNaN(n)) {
            return {
              OR: [
                { temperature: { equals: n } },
                { humidity: { equals: n } },
                { light: { equals: Math.trunc(n) } },
                { dust: { equals: Math.trunc(n) } },
                { co2: { equals: Math.trunc(n) } }
              ]
            };
          }
          return {};
        })()
      : {};

    const [total, items] = await Promise.all([
      prisma.dataSensor.count({ where }),
      prisma.dataSensor.findMany({
        where,
        orderBy: { [sortBy]: order },
        skip: (page - 1) * pageSize,
        take: pageSize
      })
    ]);

    res.json({ ok: true, total, page, pageSize, items });
  } catch (e) {
    next(e);
  }
}

const SensorBody = z.object({
  temperature: z.coerce.number().finite(),
  humidity: z.coerce.number().finite(),
  light: z.coerce.number().int(),
  dust: z.coerce.number().int().min(0).max(100).optional(),
  co2: z.coerce.number().int().min(0).max(100).optional(),
  warning: z.union([z.boolean(), z.string(), z.number()]).optional()
});

// POST /data
export async function createSensor(req, res, next) {
  try {
    const { temperature, humidity, light, dust, co2, warning } = SensorBody.parse(req.body);
    const normalizedWarning = normalizeWarning(warning, dust, co2);
    const created = await prisma.dataSensor.create({
      data: {
        temperature,
        humidity,
        light,
        dust,
        co2,
        warning: normalizedWarning,
        createdAt: nowInVietnam()
      }
    });
    res.status(201).json({ ok: true, item: created });
  } catch (e) {
    next(e);
  }
}
