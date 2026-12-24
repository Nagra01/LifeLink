"""Simulated Blood Inventory Service for GMC Blood Bank (B01).

Strictly a simulated logistics module — no patient records, donor records,
blood compatibility rules, or clinical recommendations.

Handles safe reservation on delivery start, consumption on completion,
release on cancellation, and idempotent duplicate-click protection.
"""
from __future__ import annotations

import json
import sqlite3
from contextlib import closing
import threading
from pathlib import Path
from typing import Dict

ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_INVENTORY_PATH = ROOT / "data" / "inventory.json"
DB_PATH = ROOT / "data" / "lifelink_inventory.db"

VALID_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]


class InventoryService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._default_data = json.loads(DEFAULT_INVENTORY_PATH.read_text(encoding="utf-8"))
        self.low_stock_threshold: int = int(self._default_data.get("low_stock_threshold", 10))
        self.reserved: Dict[str, int] = {g: 0 for g in VALID_GROUPS}
        self._delivery_reservations: Dict[str, dict] = {}
        self._init_db()

    def _init_db(self) -> None:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(DB_PATH)) as conn, conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS inventory (
                    blood_group TEXT PRIMARY KEY,
                    units INTEGER NOT NULL CHECK(units >= 0)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """
            )
            count = conn.execute("SELECT COUNT(*) FROM inventory").fetchone()[0]
            if count == 0:
                for g, u in self._default_data["groups"].items():
                    conn.execute("INSERT INTO inventory (blood_group, units) VALUES (?, ?)", (g, int(u)))
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                    ("low_stock_threshold", str(self.low_stock_threshold)),
                )
            else:
                row = conn.execute(
                    "SELECT value FROM settings WHERE key = ?", ("low_stock_threshold",)
                ).fetchone()
                if row:
                    self.low_stock_threshold = int(row[0])
            conn.commit()

    def _read_units_locked(self) -> Dict[str, int]:
        with closing(sqlite3.connect(DB_PATH)) as conn, conn:
            rows = conn.execute("SELECT blood_group, units FROM inventory").fetchall()
        data = {g: 0 for g in VALID_GROUPS}
        for g, u in rows:
            if g in data:
                data[g] = int(u)
        return data

    def get_snapshot(self) -> dict:
        with self._lock:
            units = self._read_units_locked()
            items = []
            total_available = 0
            total_reserved = 0
            for g in VALID_GROUPS:
                avail = units[g]
                res = self.reserved.get(g, 0)
                total_available += avail
                total_reserved += res
                if avail == 0:
                    status = "out_of_stock"
                elif avail <= self.low_stock_threshold:
                    status = "low_stock"
                else:
                    status = "available"
                items.append({
                    "blood_group": g,
                    "available_units": avail,
                    "reserved_units": res,
                    "status": status,
                })
            return {
                "simulated": True,
                "blood_bank_id": "B01",
                "disclaimer": self._default_data["disclaimer"],
                "low_stock_threshold": self.low_stock_threshold,
                "total_available_units": total_available,
                "total_reserved_units": total_reserved,
                "groups": units,
                "items": items,
            }

    def update(self, groups: Dict[str, int], low_stock_threshold: int | None = None) -> dict:
        with self._lock:
            with closing(sqlite3.connect(DB_PATH)) as conn, conn:
                for g, u in groups.items():
                    if g not in VALID_GROUPS:
                        raise ValueError(f"Unsupported blood group: {g}")
                    if int(u) < 0:
                        raise ValueError(f"Inventory cannot be negative for {g}.")
                    conn.execute(
                        "INSERT OR REPLACE INTO inventory (blood_group, units) VALUES (?, ?)",
                        (g, int(u)),
                    )
                if low_stock_threshold is not None:
                    self.low_stock_threshold = max(0, int(low_stock_threshold))
                    conn.execute(
                        "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                        ("low_stock_threshold", str(self.low_stock_threshold)),
                    )
                conn.commit()
        return self.get_snapshot()

    def reset(self) -> dict:
        with self._lock:
            self.reserved = {g: 0 for g in VALID_GROUPS}
            self._delivery_reservations.clear()
            self.low_stock_threshold = int(self._default_data.get("low_stock_threshold", 10))
            with closing(sqlite3.connect(DB_PATH)) as conn, conn:
                for g, u in self._default_data["groups"].items():
                    conn.execute(
                        "INSERT OR REPLACE INTO inventory (blood_group, units) VALUES (?, ?)",
                        (g, int(u)),
                    )
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                    ("low_stock_threshold", str(self.low_stock_threshold)),
                )
                conn.commit()
        return self.get_snapshot()

    def reserve(self, delivery_id: str, blood_group: str, units: int) -> None:
        if blood_group not in VALID_GROUPS:
            raise ValueError(f"Unsupported blood group: {blood_group}")
        if units <= 0:
            raise ValueError("Requested units must be a positive integer.")
        with self._lock:
            if delivery_id in self._delivery_reservations:
                return  # Idempotent guard
            current = self._read_units_locked()[blood_group]
            if current == 0:
                raise ValueError(f"Blood group {blood_group} is currently out of stock (0 simulated units).")
            if units > current:
                raise ValueError(
                    f"Insufficient simulated stock for {blood_group}: requested {units} units, only {current} available."
                )
            new_avail = current - units
            with closing(sqlite3.connect(DB_PATH)) as conn, conn:
                conn.execute(
                    "UPDATE inventory SET units = ? WHERE blood_group = ?",
                    (new_avail, blood_group),
                )
                conn.commit()
            self.reserved[blood_group] = self.reserved.get(blood_group, 0) + units
            self._delivery_reservations[delivery_id] = {
                "blood_group": blood_group,
                "units": units,
                "state": "reserved",
            }

    def complete(self, delivery_id: str) -> bool:
        """Finalize consumption of reserved units. Safe against duplicate clicks."""
        with self._lock:
            rec = self._delivery_reservations.get(delivery_id)
            if not rec or rec["state"] != "reserved":
                return False
            g, u = rec["blood_group"], rec["units"]
            self.reserved[g] = max(0, self.reserved.get(g, 0) - u)
            rec["state"] = "consumed"
            return True

    def cancel(self, delivery_id: str) -> bool:
        """Release reserved units back to available stock. Safe against duplicate clicks."""
        with self._lock:
            rec = self._delivery_reservations.get(delivery_id)
            if not rec or rec["state"] != "reserved":
                return False
            g, u = rec["blood_group"], rec["units"]
            current = self._read_units_locked()[g]
            with closing(sqlite3.connect(DB_PATH)) as conn, conn:
                conn.execute(
                    "UPDATE inventory SET units = ? WHERE blood_group = ?",
                    (current + u, g),
                )
                conn.commit()
            self.reserved[g] = max(0, self.reserved.get(g, 0) - u)
            rec["state"] = "released"
            return True
