import { Router } from "express";
import { createSensor } from "../controllers/dataController.js";

const router = Router();
router.post("/", createSensor);
export default router;
