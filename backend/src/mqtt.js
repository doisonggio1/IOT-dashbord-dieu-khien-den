import mqtt from "mqtt";
import { prisma } from "./db.js";
import { keepLatest } from "./utils/keepLatest.js";
import { z } from "zod";
import { nowInVietnam } from "./utils/time.js";

const MQTT_URL = process.env.MQTT_URL;
const MQTT_USERNAME = process.env.MQTT_USERNAME || undefined;
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || undefined;

export const TOPIC_SENSOR = process.env.MQTT_TOPIC_SENSOR || "esp32/data";
export const TOPIC_CMD    = process.env.MQTT_TOPIC_CMD    || "esp32/devices";
export const TOPIC_ACK    = process.env.MQTT_TOPIC_ACK    || "esp32/ack";
const KEEP_LATEST = parseInt(process.env.KEEP_LATEST || "100", 10);

if (!MQTT_URL) {
  console.warn("[MQTT] MQTT_URL not set. MQTT features will be disabled.");
}

// Connect (TLS or plain based on URL scheme)
export const mqttClient = MQTT_URL ? mqtt.connect(MQTT_URL, {
  username: MQTT_USERNAME,
  password: MQTT_PASSWORD,
  // For HiveMQ Cloud mqtts:// you usually don't need cert files; rejectUnauthorized true is fine.
  // If your Node is old/certs missing, you can uncomment next line (less secure):
  // rejectUnauthorized: false,
  reconnectPeriod: 2000,
  connectTimeout: 30_000,
  protocolVersion: 4
}) : null;

const normalizeWarning = (input, dust, co2) => {
  if (typeof input === "boolean") return input;
  if (typeof input === "number") return input !== 0;
  if (typeof input === "string") {
    const s = input.trim().toLowerCase();
    if (!s) return null;
    if (["1", "true", "on", "yes", "warn", "warning", "alert"].includes(s)) return true;
    if (["0", "false", "off", "no"].includes(s)) return false;
  }
  if (typeof dust === "number" && typeof co2 === "number") {
    return dust > 50 && co2 > 50;
  }
  return null;
};

if (mqttClient) {
  mqttClient.on("connect", () => {
    console.log("[MQTT] connected");
    mqttClient.subscribe(TOPIC_SENSOR, (err) => {
      if (err) console.error("[MQTT] subscribe error:", err.message);
      else console.log("[MQTT] subscribed:", TOPIC_SENSOR);
    });
  });

  mqttClient.on("error", (err) => {
    console.error("[MQTT] error:", err.message);
  });

  mqttClient.on("message", async (topic, payloadBuf) => {
    try {
      if (topic !== TOPIC_SENSOR) return;
      const text = payloadBuf.toString("utf8");
      let raw;
      try { raw = JSON.parse(text); }
      catch {
        console.warn("[MQTT] invalid JSON:", text);
        return;
      }

      const SensorMessage = z.object({
        temperature: z.coerce.number().finite(),
        humidity: z.coerce.number().finite(),
        light: z.coerce.number().int(),
        dust: z.coerce.number().int().min(0).max(100).optional(),
        co2: z.coerce.number().int().min(0).max(100).optional(),
        rain: z.coerce.number().int().min(0).max(100).optional(),
        warning: z.union([z.boolean(), z.string(), z.number()]).optional()
      });

      const parsed = SensorMessage.safeParse(raw);
      if (!parsed.success) {
        console.warn("[MQTT] invalid payload:", parsed.error.flatten());
        return;
      }

      const data = parsed.data;
      const normalizedWarning = normalizeWarning(data.warning, data.dust, data.co2);
      const created = await prisma.dataSensor.create({
        data: {
          temperature: data.temperature,
          humidity: data.humidity,
          light: data.light,
          dust: data.dust,
          co2: data.co2,
          rain: data.rain,
          warning: normalizedWarning,
          createdAt: nowInVietnam()
        }
      });

      // Keep only last N
      await keepLatest("dataSensor", KEEP_LATEST);

      // Ack
      publishAck({ ok: true, id: created.id, ts: Date.now() });
    } catch (e) {
      console.error("[MQTT] message error:", e);
    }
  });
}

export function publishCommand(device, action) {
  if (!mqttClient) return;
  const msg = JSON.stringify({ device, action });
  mqttClient.publish(TOPIC_CMD, msg);
}

export function publishAck(data) {
  if (!mqttClient) return;
  mqttClient.publish(TOPIC_ACK, JSON.stringify(data));
}
