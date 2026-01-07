import "dotenv/config";
import { prisma } from "../src/db.js";

async function fixTimestamps() {
  // subtract 7 hours from historical records that were stored with manual UTC+7 offset
  const deltaHours = 7;
  const dataSensorUpdated = await prisma.$executeRawUnsafe(
    `UPDATE DataSensor SET created_at = DATE_SUB(created_at, INTERVAL ${deltaHours} HOUR)`
  );
  const actionHistoryUpdated = await prisma.$executeRawUnsafe(
    `UPDATE ActionHistory SET created_at = DATE_SUB(created_at, INTERVAL ${deltaHours} HOUR)`
  );
  return { dataSensorUpdated, actionHistoryUpdated };
}

fixTimestamps()
  .then((result) => {
    console.log("Timestamp fix completed:", result);
  })
  .catch((error) => {
    console.error("Timestamp fix failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
