import { Router } from "express";
import { getTableData } from "../controllers/dataController.js";
import { getActionTable, createAction } from "../controllers/actionController.js";

const router = Router();

// Data sensor
router.get("/data", getTableData);

// Action history
router.get("/action", getActionTable);
router.post("/action", createAction);

export default router;
