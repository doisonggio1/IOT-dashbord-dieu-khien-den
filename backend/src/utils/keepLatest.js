import { prisma } from "../db.js";

// Pass a Prisma model or its name (e.g., "dataSensor")
export async function keepLatest(modelOrName, keep = 100) {
  const model = typeof modelOrName === "string" ? prisma[modelOrName] : modelOrName;
  if (!model || typeof model.findMany !== "function") {
    throw new Error("keepLatest: invalid model");
  }

  const ids = await model.findMany({
    select: { id: true },
    orderBy: { id: "desc" },
    skip: keep
  });
  if (ids.length) {
    const minId = ids[ids.length - 1].id;
    await model.deleteMany({ where: { id: { lt: minId } } });
  }
}
