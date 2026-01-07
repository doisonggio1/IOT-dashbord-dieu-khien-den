import { prisma } from "../db.js";
import { z } from "zod";
import { publishCommand } from "../mqtt.js";
import { nowInVietnam } from "../utils/time.js";

const ListFilter = z.object({
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(100).default(20),
  order: z.enum(["asc", "desc"]).default("desc")
});

export async function getActionTable(req, res, next) {
  try {
    const { page, pageSize, order } = ListFilter.parse(req.query);

    const [total, items] = await Promise.all([
      prisma.actionHistory.count(),
      prisma.actionHistory.findMany({
        orderBy: { id: order },
        skip: (page - 1) * pageSize,
        take: pageSize
      })
    ]);

    res.json({ ok: true, total, page, pageSize, items });
  } catch (e) {
    next(e);
  }
}

const ActionBody = z.object({
  device: z.enum(["AIR_CONDITIONER", "LED", "FAN"]),
  action: z.enum(["ON", "OFF"])
});

// POST /table/action
export async function createAction(req, res, next) {
  try {
    const { device, action } = ActionBody.parse(req.body);

    // send command via MQTT
    publishCommand(device, action);

    // save history
    const created = await prisma.actionHistory.create({ data: { device, action, createdAt: nowInVietnam() } });

    res.status(201).json({ ok: true, item: created });
  } catch (e) {
    next(e);
  }
}
