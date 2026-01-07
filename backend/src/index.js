import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import fs from "fs";
import yaml from "js-yaml";

import tableRoutes from "./routes/table.js";
import dataRoutes from "./routes/data.js";
import { errorHandler } from "./middlewares/error.js";
import "./mqtt.js";

const app = express();

// Security + logs
app.use(helmet());
app.use(morgan("dev"));

// CORS for all localhost in dev (+ allow requests without Origin, e.g., Postman)
app.use(cors({
  origin(origin, cb) {
    if (!origin || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")) {
      return cb(null, true);
    }
    return cb(new Error("CORS blocked for origin: " + origin));
  },
  credentials: false
}));

app.use(express.json());

// API Docs (Swagger UI)
try {
  const openapi = yaml.load(fs.readFileSync(new URL("../openapi.yaml", import.meta.url)));
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(openapi, {
      customCss: ".swagger-ui section.models { display: none; }"
    })
  );
} catch (err) {
  console.error("Failed to load OpenAPI spec:", err?.message || err);
}

// Health
app.get("/", (req, res) => res.json({ ok: true, service: "iot-backend", ts: Date.now() }));
app.get("/health", (req, res) => res.json({ ok: true, service: "iot-dashboard-backend" }));

// Routes
app.use("/table", tableRoutes); // /table/data, /table/action
app.use("/data", dataRoutes);   // POST /data

// Error handler
app.use(errorHandler);

// Start
const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`✅ API listening on http://localhost:${PORT}`));

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("🛑 Shutting down...");
  try { (await import("./db.js")).prisma.$disconnect(); } catch {}
  process.exit(0);
});
